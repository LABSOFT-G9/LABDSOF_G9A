package pt.isep.bmc.dispatch.adapters.out.calendar;

import java.io.IOException;

/** A bearer token for Google Calendar, renewed before it expires. */
interface AccessTokens {

    /**
     * The current token.
     *
     * @throws IOException when no token can be obtained, for example a revoked
     *     key or Google's token endpoint unreachable: nothing is sent then
     */
    String current() throws IOException;
}
